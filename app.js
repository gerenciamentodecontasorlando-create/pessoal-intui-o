/* BTX Agenda Premium — Intuição
   - offline-first
   - IndexedDB for patients + appointments
   - Documents with live preview + print-to-PDF (window.print)
*/

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

/* ------------------------------
   IndexedDB (tiny helper)
--------------------------------*/
const DB_NAME = 'btx_agenda_intuicao';
const DB_VER = 1;
let db;

function idbOpen(){
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = (e) => {
      const db = req.result;
      if(!db.objectStoreNames.contains('patients')){
        const s = db.createObjectStore('patients', { keyPath:'id' });
        s.createIndex('name', 'name', { unique:false });
        s.createIndex('phone', 'phone', { unique:false });
        s.createIndex('updatedAt', 'updatedAt', { unique:false });
      }
      if(!db.objectStoreNames.contains('appointments')){
        const s = db.createObjectStore('appointments', { keyPath:'id' });
        s.createIndex('date', 'date', { unique:false });
        s.createIndex('patientId', 'patientId', { unique:false });
        s.createIndex('updatedAt', 'updatedAt', { unique:false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function tx(store, mode='readonly'){
  return db.transaction(store, mode).objectStore(store);
}
function idbPut(store, val){
  return new Promise((resolve, reject) => {
    const req = tx(store,'readwrite').put(val);
    req.onsuccess = () => resolve(val);
    req.onerror = () => reject(req.error);
  });
}
function idbDel(store, key){
  return new Promise((resolve, reject) => {
    const req = tx(store,'readwrite').delete(key);
    req.onsuccess = () => resolve(true);
    req.onerror = () => reject(req.error);
  });
}
function idbGet(store, key){
  return new Promise((resolve, reject) => {
    const req = tx(store).get(key);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}
function idbAll(store){
  return new Promise((resolve, reject) => {
    const req = tx(store).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}
function uid(prefix='id'){
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2,8)}`;
}
function nowISO(){
  return new Date().toISOString();
}

/* ------------------------------
   Settings (localStorage)
--------------------------------*/
const SETTINGS_KEY = 'btx_settings_intuicao_v1';
function getSettings(){
  try{
    const raw = localStorage.getItem(SETTINGS_KEY);
    if(raw) return JSON.parse(raw);
  }catch(e){}
  return {
    profName: '',
    profReg: '',
    profPhone: '',
    profEmail: '',
    profAddr: '',
    meds: [
      'Dipirona 500mg — 1cp 6/6h por 3 dias',
      'Paracetamol 750mg — 1cp 8/8h por 3 dias',
      'Ibuprofeno 600mg — 1cp 8/8h por 3 dias',
      'Amoxicilina 500mg — 1cp 8/8h por 7 dias',
      'Azitromicina 500mg — 1cp 1x/dia por 3 dias',
      'Clorexidina 0,12% — bochechar 15ml 12/12h por 7 dias',
    ]
  };
}
function saveSettings(s){
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
}

/* ------------------------------
   Router
--------------------------------*/
function setActiveRoute(route){
  $$('.route').forEach(r => r.classList.remove('active'));
  const el = $(`#route-${route}`);
  if(el) el.classList.add('active');

  $$('.nav-item').forEach(a => a.classList.toggle('active', a.dataset.route === route));

  const titleMap = { agenda:'Agenda', pacientes:'Pacientes', documentos:'Documentos', config:'Config' };
  $('#topbarTitle').textContent = titleMap[route] || 'BTX Agenda';
}
function getRoute(){
  const h = location.hash || '#/agenda';
  const m = h.match(/^#\/([a-zA-Z0-9_-]+)/);
  return m ? m[1] : 'agenda';
}
window.addEventListener('hashchange', () => bootRoute());

/* ------------------------------
   State
--------------------------------*/
let state = {
  patients: [],
  appointments: [],
  selectedPatientId: null,
  selectedAppointmentId: null,
  activeDoc: null
};

/* ------------------------------
   UI helpers
--------------------------------*/
function esc(s){ return (s||'').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])); }
function formatPhoneForWhats(phone){
  const digits = (phone||'').replace(/\D/g,'');
  if(!digits) return '';
  // Brazil: 55 + number
  if(digits.startsWith('55')) return digits;
  return '55'+digits;
}
function badgeForStatus(st){
  const map = {
    confirmado: ['Confirmado','ok'],
    pendente: ['Pendente','warn'],
    faltou: ['Faltou','bad'],
    realizado: ['Realizado','ok'],
  };
  const [label, cls] = map[st] || [st,'warn'];
  return `<span class="badge ${cls}">${label}</span>`;
}
function prettyDate(iso){
  // iso: YYYY-MM-DD
  const [y,m,d] = (iso||'').split('-').map(Number);
  if(!y) return '';
  const dt = new Date(Date.UTC(y,m-1,d));
  return dt.toLocaleDateString('pt-BR', { timeZone:'UTC' });
}
function todayISO(){
  const dt = new Date();
  const y = dt.getFullYear();
  const m = String(dt.getMonth()+1).padStart(2,'0');
  const d = String(dt.getDate()).padStart(2,'0');
  return `${y}-${m}-${d}`;
}

/* ------------------------------
   Data loading
--------------------------------*/
async function loadAll(){
  state.patients = await idbAll('patients');
  state.patients.sort((a,b) => (b.updatedAt||'').localeCompare(a.updatedAt||''));

  state.appointments = await idbAll('appointments');
  state.appointments.sort((a,b) => (a.date+a.time).localeCompare(b.date+b.time));
}
function patientById(id){ return state.patients.find(p => p.id === id) || null; }
function apptById(id){ return state.appointments.find(a => a.id === id) || null; }

/* ------------------------------
   Agenda screen
--------------------------------*/
function renderAgenda(){
  const date = $('#agendaDate').value || todayISO();
  const items = state.appointments.filter(a => a.date === date).sort((x,y)=>(x.time||'').localeCompare(y.time||''));
  const list = $('#agendaList');

  if(items.length === 0){
    list.innerHTML = `<div class="empty"><div class="empty-title">Sem agendamentos</div><div class="empty-sub">Clique em “Novo”.</div></div>`;
    return;
  }
  list.innerHTML = items.map(a => {
    const p = patientById(a.patientId);
    const active = a.id === state.selectedAppointmentId ? 'active' : '';
    return `
      <div class="item ${active}" data-appt="${a.id}">
        <div class="row" style="justify-content:space-between">
          <div class="item-title">${esc(a.time||'--:--')} • ${esc(p?.name || 'Paciente')}</div>
          ${badgeForStatus(a.status)}
        </div>
        <div class="item-sub">${esc(a.reason||'')} ${p?.phone ? '• '+esc(p.phone):''}</div>
      </div>
    `;
  }).join('');

  $$('#agendaList .item').forEach(el => el.addEventListener('click', () => {
    state.selectedAppointmentId = el.dataset.appt;
    renderAgenda();
    renderApptDetails();
  }));
}

function renderApptDetails(){
  const box = $('#agDetails');
  const a = apptById(state.selectedAppointmentId);
  if(!a){
    box.className = 'empty';
    box.innerHTML = `<div class="empty-title">Nada selecionado</div><div class="empty-sub">Clique em um item da agenda.</div>`;
    return;
  }
  const p = patientById(a.patientId);
  state.selectedPatientId = a.patientId;

  box.className = '';
  box.innerHTML = `
    <div class="subcard">
      <div class="h2">${esc(p?.name || 'Paciente')}</div>
      <div class="muted">${prettyDate(a.date)} • ${esc(a.time||'--:--')} • ${badgeForStatus(a.status)}</div>
      <div class="print-box" style="margin-top:12px">
        <div class="print-label">Motivo / Observação</div>
        <div class="print-text">${esc(a.reason||'—')}</div>
      </div>
      <div class="print-box">
        <div class="print-label">Contato</div>
        <div class="print-text">${esc(p?.phone || '—')}</div>
      </div>
    </div>
  `;

  $('#btnWhats').disabled = !(p?.phone);
  $('#btnAtDoc').disabled = false;
  $('#btnDelAg').disabled = false;
}

async function saveAppointmentFromModal(){
  const date = $('#agDate').value || todayISO();
  const time = $('#agTime').value || '08:00';
  const patientId = $('#agPatient').value || '';
  const reason = $('#agReason').value || '';
  const status = $('#agStatus').value || 'confirmado';

  if(!patientId){
    alert('Escolha um paciente.');
    return;
  }
  const appt = {
    id: uid('ag'),
    date, time, patientId, reason, status,
    createdAt: nowISO(),
    updatedAt: nowISO()
  };
  await idbPut('appointments', appt);
  await loadAll();
  state.selectedAppointmentId = appt.id;
  closeModal('#modalAg');
  renderAgenda();
  renderApptDetails();
}

async function deleteSelectedAppointment(){
  const a = apptById(state.selectedAppointmentId);
  if(!a) return;
  if(!confirm('Excluir este agendamento?')) return;
  await idbDel('appointments', a.id);
  await loadAll();
  state.selectedAppointmentId = null;
  renderAgenda();
  renderApptDetails();
}

/* ------------------------------
   Patients
--------------------------------*/
function fillPatientSelect(selectEl, includeEmpty=true){
  const opts = state.patients
    .slice()
    .sort((a,b)=> (a.name||'').localeCompare(b.name||'', 'pt-BR'))
    .map(p => `<option value="${p.id}">${esc(p.name || 'Sem nome')} ${p.phone? '• '+esc(p.phone):''}</option>`)
    .join('');
  selectEl.innerHTML = (includeEmpty ? `<option value="">— selecione —</option>` : '') + opts;
}
function renderPatientsList(){
  const q = ($('#patientSearch').value || '').trim().toLowerCase();
  const list = $('#patientsList');
  const items = state.patients
    .filter(p => {
      if(!q) return true;
      return (p.name||'').toLowerCase().includes(q) || (p.phone||'').toLowerCase().includes(q);
    })
    .sort((a,b)=> (a.name||'').localeCompare(b.name||'', 'pt-BR'));

  if(items.length === 0){
    list.innerHTML = `<div class="empty"><div class="empty-title">Nenhum paciente</div><div class="empty-sub">Clique em “Novo”.</div></div>`;
    return;
  }
  list.innerHTML = items.map(p => {
    const active = p.id === state.selectedPatientId ? 'active' : '';
    return `
      <div class="item ${active}" data-pid="${p.id}">
        <div class="item-title">${esc(p.name || 'Sem nome')}</div>
        <div class="item-sub">${esc(p.phone || '')}</div>
      </div>
    `;
  }).join('');

  $$('#patientsList .item').forEach(el => el.addEventListener('click', () => {
    state.selectedPatientId = el.dataset.pid;
    loadPatientToForm();
    renderPatientsList();
    refreshDocPatientSelects();
  }));
}

function loadPatientToForm(){
  const p = patientById(state.selectedPatientId);
  if(!p){
    $('#ptName').value = '';
    $('#ptDob').value = '';
    $('#ptPhone').value = '';
    $('#ptCpf').value = '';
    $('#ptAddr').value = '';
    $('#ptNotes').value = '';
    $('#ptMeta').textContent = '';
    return;
  }
  $('#ptName').value = p.name || '';
  $('#ptDob').value = p.dob || '';
  $('#ptPhone').value = p.phone || '';
  $('#ptCpf').value = p.cpf || '';
  $('#ptAddr').value = p.addr || '';
  $('#ptNotes').value = p.notes || '';
  $('#ptMeta').textContent = `Atualizado: ${new Date(p.updatedAt||p.createdAt||nowISO()).toLocaleString('pt-BR')}`;
}

async function savePatientFromForm(){
  const name = ($('#ptName').value || '').trim();
  if(!name){
    alert('Nome é obrigatório.');
    return;
  }
  const existing = patientById(state.selectedPatientId);
  const p = {
    id: existing?.id || uid('pt'),
    name,
    dob: $('#ptDob').value || '',
    phone: ($('#ptPhone').value || '').trim(),
    cpf: ($('#ptCpf').value || '').trim(),
    addr: ($('#ptAddr').value || '').trim(),
    notes: ($('#ptNotes').value || '').trim(),
    createdAt: existing?.createdAt || nowISO(),
    updatedAt: nowISO()
  };
  await idbPut('patients', p);
  await loadAll();
  state.selectedPatientId = p.id;
  renderPatientsList();
  loadPatientToForm();
  refreshDocPatientSelects();
  fillPatientSelect($('#agPatient'), true);
}

async function deleteSelectedPatient(){
  const p = patientById(state.selectedPatientId);
  if(!p) return;
  if(!confirm('Excluir este paciente? Isso não remove agendamentos já criados.')) return;
  await idbDel('patients', p.id);
  await loadAll();
  state.selectedPatientId = null;
  renderPatientsList();
  loadPatientToForm();
  refreshDocPatientSelects();
  fillPatientSelect($('#agPatient'), true);
}

/* ------------------------------
   Documents
--------------------------------*/
const DOCS = {
  ficha: {
    title: 'Ficha Clínica',
    sub: 'Anamnese + exame + conduta',
    presets: [
      `QUEIXA PRINCIPAL:\n\nHDA:\n\nANTECEDENTES (HAS/DM/ALERGIAS/MEDICAÇÕES):\n\nHÁBITOS:\n\nEXAME CLÍNICO:\n\nIMPRESSÃO DIAGNÓSTICA:\n\nCONDUTA/PLANO:\n`,
      `ANAMNESE:\n- Queixa:\n- Início e evolução:\n- Dor (0–10):\n\nHISTÓRICO MÉDICO:\n- Doenças:\n- Medicações:\n- Alergias:\n\nEXAME:\n- Extraoral:\n- Intraoral:\n\nPLANO:\n`,
      `EVOLUÇÃO / RETORNO:\n\nSINAIS/VITAIS (se aplicável):\n\nCONDUTA REALIZADA:\n\nORIENTAÇÕES:\n\nPRÓXIMO PASSO:\n`
    ],
    favorites: false
  },
  receita: {
    title: 'Receituário',
    sub: 'Modelos rápidos + favoritos',
    presets: [
      `1) Dipirona 500mg — 1cp 6/6h se dor por 3 dias.\n2) Enxaguante clorexidina 0,12% — 15ml 12/12h por 7 dias.\n\nOrientações: repouso relativo e retorno se piora.`,
      `1) Ibuprofeno 600mg — 1cp 8/8h por 3 dias (após refeições).\n2) Omeprazol 20mg — 1cp em jejum enquanto usar anti-inflamatório.\n\nOrientações: evitar álcool e manter hidratação.`,
      `1) Amoxicilina 500mg — 1cp 8/8h por 7 dias.\n2) Dipirona 500mg — 1cp 6/6h se dor por 3 dias.\n\nOrientações: completar antibiótico e retorno em 48–72h.`
    ],
    favorites: true
  },
  atestado: {
    title: 'Atestado',
    sub: 'Texto simples e direto',
    presets: [
      `Atesto para os devidos fins que o(a) paciente compareceu nesta data para atendimento, necessitando de afastamento de suas atividades por 01 (um) dia.`,
      `Atesto que o(a) paciente esteve sob meus cuidados, devendo permanecer em repouso por 02 (dois) dias, a contar desta data.`,
      `Atesto que o(a) paciente encontra-se apto(a) para retornar às suas atividades, não havendo impedimentos clínicos no momento.`
    ],
    favorites: false
  },
  laudo: {
    title: 'Laudo',
    sub: 'Descrição + conclusão',
    presets: [
      `DESCRIÇÃO:\n\nCONCLUSÃO:\n\nCONDUTA / ENCAMINHAMENTO:\n`,
      `RELATO CLÍNICO:\n\nACHADOS:\n\nIMPRESSÃO:\n\nRECOMENDAÇÕES:\n`,
      `EXAME/AVALIAÇÃO:\n\nRESULTADO:\n\nOBSERVAÇÕES:\n`
    ],
    favorites: false
  },
  orcamento: {
    title: 'Orçamento',
    sub: 'Texto livre (sem soma)',
    presets: [
      `Procedimentos:\n- \n- \n\nCondições:\n- \n\nValidade: 30 dias.`,
      `Plano de tratamento proposto:\n- \n\nObservações:\n- \n`,
      `Serviços:\n- \n\nForma de pagamento:\n- \n`
    ],
    favorites: false
  },
  recibo: {
    title: 'Recibo',
    sub: 'Valor + descrição',
    presets: [
      `Recebi do(a) paciente a quantia de R$ ______ referente a _________________________________.`,
      `Recebi a quantia de R$ ______ pelos serviços prestados nesta data.`,
      `Recebi do(a) paciente a quantia de R$ ______ referente ao tratamento/consulta.`
    ],
    favorites: false
  }
};

function refreshDocPatientSelects(){
  const docSel = $('#docPatient');
  fillPatientSelect(docSel, true);
  if(state.selectedPatientId) docSel.value = state.selectedPatientId;

  const agSel = $('#agPatient');
  fillPatientSelect(agSel, true);

  const optSel = $('#agPatient');
  if(state.selectedPatientId && !optSel.value) optSel.value = state.selectedPatientId;
}

function setActiveDoc(docKey){
  const d = DOCS[docKey];
  state.activeDoc = docKey;

  $('#editorTitle').textContent = d.title;
  $('#editorSub').textContent = d.sub;

  $('#btnPreset1').textContent = 'Modelo 1';
  $('#btnPreset2').textContent = 'Modelo 2';
  $('#btnPreset3').textContent = 'Modelo 3';

  $('#favoritesWrap').classList.toggle('hidden', !d.favorites);
  if(d.favorites){
    renderFavorites();
  }

  $('#docText').value = d.presets[0] || '';
  updatePreview();
}

function renderFavorites(){
  const s = getSettings();
  const meds = (s.meds || []).map(x => x.trim()).filter(Boolean);
  const wrap = $('#favList');
  wrap.innerHTML = meds.length ? meds.map((m, idx) => `
    <div class="fav" data-med="${esc(m)}">
      <input type="checkbox" />
      <div>
        <div class="h3">${esc(m.split('—')[0].trim())}</div>
        <div class="muted tiny">${esc(m)}</div>
      </div>
    </div>
  `).join('') : `<div class="muted">Sem favoritos. Vá em Config e adicione.</div>`;

  $$('#favList .fav').forEach(el => el.addEventListener('click', (e) => {
    const txt = el.getAttribute('data-med') || '';
    const cb = el.querySelector('input');
    cb.checked = !cb.checked;
    if(cb.checked){
      const t = $('#docText');
      t.value = (t.value.trim() ? (t.value.trim() + '\n') : '') + txt;
      t.value += '\n';
      updatePreview();
    }
  }));
}

function getSelectedPatientForDoc(){
  const pid = $('#docPatient').value || state.selectedPatientId || '';
  return patientById(pid);
}

function makePrintHtml(docKey, text){
  const s = getSettings();
  const p = getSelectedPatientForDoc();
  const d = DOCS[docKey];

  const addDate = $('#chkAddDate').checked;
  const addSig  = $('#chkAddSig').checked;

  const today = new Date().toLocaleDateString('pt-BR');
  const nowTime = new Date().toLocaleTimeString('pt-BR', { hour:'2-digit', minute:'2-digit' });

  const headLeft = `
    <h1 class="print-title">${esc(d.title)}</h1>
    <div class="print-sub">${p ? `Paciente: <b>${esc(p.name)}</b>${p.phone ? ` • ${esc(p.phone)}`:''}` : 'Paciente: —'}</div>
    <div class="print-sub">${addDate ? `Data: ${today} • ${nowTime}` : ''}</div>
  `;

  const prof = `
    <div class="smallprint">
      <b>${esc(s.profName || '')}</b><br>
      ${esc(s.profReg || '')}<br>
      ${esc(s.profPhone || '')}${s.profEmail ? ` • ${esc(s.profEmail)}`:''}<br>
      ${esc(s.profAddr || '')}
    </div>
  `;

  const sig = addSig ? `
    <div class="sign">
      <div class="line">Assinatura do profissional</div>
      <div class="line">${esc(s.profReg || 'Registro')}</div>
    </div>
  ` : '';

  return `
    <div class="print-h">
      <div>${headLeft}</div>
      <div style="text-align:right">${prof}</div>
    </div>

    <div class="print-box">
      <div class="print-label">Conteúdo</div>
      <div class="print-text">${esc(text || '—')}</div>
    </div>

    ${sig}
  `;
}

function updatePreview(){
  const docKey = state.activeDoc;
  if(!docKey){
    $('#printArea').innerHTML = `<div class="print-text">Selecione um documento.</div>`;
    return;
  }
  const text = $('#docText').value || '';
  $('#printArea').innerHTML = makePrintHtml(docKey, text);
}

function printDoc(){
  updatePreview();
  // Give browser a beat to layout
  setTimeout(() => window.print(), 80);
}

/* ------------------------------
   Export / Import
--------------------------------*/
async function exportJSON(){
  const payload = {
    version: 1,
    exportedAt: nowISO(),
    patients: await idbAll('patients'),
    appointments: await idbAll('appointments'),
    settings: getSettings()
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type:'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `BTX_Export_${new Date().toISOString().slice(0,10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

async function importJSON(file){
  const txt = await file.text();
  const payload = JSON.parse(txt);
  if(!payload || !payload.patients || !payload.appointments){
    alert('Arquivo inválido.');
    return;
  }
  // write all
  for(const p of payload.patients) await idbPut('patients', p);
  for(const a of payload.appointments) await idbPut('appointments', a);
  if(payload.settings) saveSettings(payload.settings);

  await loadAll();
  refreshAllUI();
  alert('Importado com sucesso.');
}

/* ------------------------------
   Config
--------------------------------*/
function renderConfig(){
  const s = getSettings();
  $('#cfgName').value = s.profName || '';
  $('#cfgReg').value = s.profReg || '';
  $('#cfgPhone').value = s.profPhone || '';
  $('#cfgEmail').value = s.profEmail || '';
  $('#cfgAddr').value = s.profAddr || '';
  $('#cfgMeds').value = (s.meds || []).join('\n');
}

function saveConfig(){
  const s = getSettings();
  s.profName = ($('#cfgName').value||'').trim();
  s.profReg  = ($('#cfgReg').value||'').trim();
  s.profPhone= ($('#cfgPhone').value||'').trim();
  s.profEmail= ($('#cfgEmail').value||'').trim();
  s.profAddr = ($('#cfgAddr').value||'').trim();
  saveSettings(s);
  alert('Configurações salvas.');
  updatePreview();
}

function saveMeds(){
  const s = getSettings();
  const lines = ($('#cfgMeds').value||'').split('\n').map(x=>x.trim()).filter(Boolean);
  s.meds = lines;
  saveSettings(s);
  alert('Favoritos salvos.');
  if(state.activeDoc === 'receita') renderFavorites();
}

async function seedDemo(){
  // seed patients + appointments (non-destructive)
  const demoPts = [
    { name:'Paciente Demo 1', phone:'(91) 98888-1111' },
    { name:'Paciente Demo 2', phone:'(91) 97777-2222' },
  ];
  for(const d of demoPts){
    const p = {
      id: uid('pt'),
      name: d.name,
      dob: '',
      phone: d.phone,
      cpf: '',
      addr: '',
      notes: '',
      createdAt: nowISO(),
      updatedAt: nowISO()
    };
    await idbPut('patients', p);
  }
  await loadAll();
  refreshAllUI();
  alert('Dados de exemplo inseridos.');
}

/* ------------------------------
   Boot + UI wiring
--------------------------------*/
function openModal(sel){ $(sel).classList.remove('hidden'); }
function closeModal(sel){ $(sel).classList.add('hidden'); }

function refreshAllUI(){
  renderAgenda();
  renderApptDetails();
  renderPatientsList();
  loadPatientToForm();
  refreshDocPatientSelects();
  renderConfig();
  if(state.activeDoc) updatePreview();
}

async function bootRoute(){
  const route = getRoute();
  setActiveRoute(route);

  // per-route init
  if(route === 'agenda'){
    $('#agendaDate').value = $('#agendaDate').value || todayISO();
    renderAgenda();
    renderApptDetails();
  }
  if(route === 'pacientes'){
    renderPatientsList();
    loadPatientToForm();
  }
  if(route === 'documentos'){
    refreshDocPatientSelects();
    // If no doc selected, default to ficha
    if(!state.activeDoc) setActiveDoc('ficha');
    updatePreview();
  }
  if(route === 'config'){
    renderConfig();
  }
}

async function init(){
  db = await idbOpen();
  await loadAll();

  // default selections
  $('#agendaDate').value = todayISO();
  refreshDocPatientSelects();

  // Sidebar mobile
  $('#btnMenu').addEventListener('click', () => $('#sidebar').classList.toggle('open'));
  $$('.nav-item').forEach(a => a.addEventListener('click', () => $('#sidebar').classList.remove('open')));

  // Agenda actions
  $('#btnNewAg').addEventListener('click', () => {
    $('#agDate').value = $('#agendaDate').value || todayISO();
    $('#agTime').value = '08:00';
    $('#agReason').value = '';
    $('#agStatus').value = 'confirmado';
    fillPatientSelect($('#agPatient'), true);
    if(state.selectedPatientId) $('#agPatient').value = state.selectedPatientId;
    openModal('#modalAg');
  });
  $('#btnCloseAg').addEventListener('click', () => closeModal('#modalAg'));
  $('#btnCancelAg').addEventListener('click', () => closeModal('#modalAg'));
  $('#btnSaveAg').addEventListener('click', saveAppointmentFromModal);
  $('#agendaDate').addEventListener('change', () => { renderAgenda(); renderApptDetails(); });

  $('#btnDelAg').addEventListener('click', deleteSelectedAppointment);
  $('#btnAtDoc').addEventListener('click', () => location.hash = '#/documentos');
  $('#btnWhats').addEventListener('click', () => {
    const a = apptById(state.selectedAppointmentId);
    const p = a ? patientById(a.patientId) : patientById(state.selectedPatientId);
    if(!p?.phone) return;
    const num = formatPhoneForWhats(p.phone);
    const msg = encodeURIComponent(`Olá, ${p.name}. Confirma seu atendimento?`);
    window.open(`https://wa.me/${num}?text=${msg}`, '_blank');
  });

  // Patients wiring
  $('#patientSearch').addEventListener('input', renderPatientsList);
  $('#btnNewPt').addEventListener('click', () => {
    state.selectedPatientId = null;
    loadPatientToForm();
    renderPatientsList();
  });
  $('#btnSavePt').addEventListener('click', savePatientFromForm);
  $('#btnDelPt').addEventListener('click', deleteSelectedPatient);
  $('#btnToAgenda').addEventListener('click', () => {
    if(!state.selectedPatientId){
      alert('Salve o paciente antes.');
      return;
    }
    location.hash = '#/agenda';
    $('#btnNewAg').click();
  });

  // Documents wiring
  $$('.doc-card').forEach(btn => btn.addEventListener('click', () => setActiveDoc(btn.dataset.doc)));
  $('#docText').addEventListener('input', updatePreview);
  $('#chkAddDate').addEventListener('change', updatePreview);
  $('#chkAddSig').addEventListener('change', updatePreview);
  $('#docPatient').addEventListener('change', () => { state.selectedPatientId = $('#docPatient').value || null; updatePreview(); });

  $('#btnPreset1').addEventListener('click', () => {
    const d = DOCS[state.activeDoc];
    if(!d) return;
    $('#docText').value = d.presets[0] || '';
    updatePreview();
  });
  $('#btnPreset2').addEventListener('click', () => {
    const d = DOCS[state.activeDoc];
    if(!d) return;
    $('#docText').value = d.presets[1] || '';
    updatePreview();
  });
  $('#btnPreset3').addEventListener('click', () => {
    const d = DOCS[state.activeDoc];
    if(!d) return;
    $('#docText').value = d.presets[2] || '';
    updatePreview();
  });

  $('#btnPrint').addEventListener('click', printDoc);

  // Quick doc
  $('#btnQuickDoc').addEventListener('click', () => openModal('#modalQuick'));
  $('#btnCloseQuick').addEventListener('click', () => closeModal('#modalQuick'));
  $('#btnCancelQuick').addEventListener('click', () => closeModal('#modalQuick'));

  // Config wiring
  $('#btnSaveCfg').addEventListener('click', saveConfig);
  $('#btnSaveMeds').addEventListener('click', saveMeds);
  $('#btnResetDemo').addEventListener('click', seedDemo);

  // Export/Import
  $('#btnExport').addEventListener('click', exportJSON);
  $('#fileImport').addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if(!f) return;
    await importJSON(f);
    e.target.value = '';
  });

  // Boot route
  await bootRoute();
}
init();
