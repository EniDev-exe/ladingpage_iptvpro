'use strict';
const CONFIG = {
  API_BASE_URL: 'https://iptvmais.onrender.com',
  // Só para exibir. O servidor tem a tabela oficial e ignora qualquer valor enviado daqui
  PLANS: [
    { key: '1m', label: '1 Mês', months: 1, price: 10 },
    { key: '3m', label: '3 Meses', months: 3, price: 28 },
    { key: '6m', label: '6 Meses', months: 6, price: 50, badge: 'Mais Popular' },
    { key: '12m', label: '12 Meses', months: 12, price: 100, badge: 'Melhor Valor' }
  ],
  WHATSAPP: '' // ex.: '5571999999999' (DDI + DDD + número). Vazio esconde o botão
};

const $ = (id) => document.getElementById(id);
const money = (n) => 'R$ ' + n.toFixed(2).replace('.', ',');
const fmtDate = (iso) => new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
let code = '', plan = 'unset', baseline = null, pollTimer = null, countdown = null, busy = false;

function show(id) { ['s-device', 's-plans', 's-pix', 's-done'].forEach((s) => ($(s).hidden = s !== id && !(id === 's-plans' && s === 's-device'))); }
function toast(text) { const t = $('toast'); t.textContent = text; t.hidden = false; setTimeout(() => (t.hidden = true), 1800); }
function fail(id, text) { $(id).textContent = text; $(id).hidden = !text; }

// O Render gratuito dorme: avisa se a resposta demorar e espera até 70 s
async function api(path, options) {
  const cold = setTimeout(() => { $('notice').textContent = 'Acordando o servidor, isso pode levar até 1 minuto na primeira vez…'; $('notice').hidden = false; }, 3500);
  const ctrl = new AbortController(), timeout = setTimeout(() => ctrl.abort(), 70000);
  try {
    const r = await fetch(CONFIG.API_BASE_URL + path, { ...options, signal: ctrl.signal });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  } finally { clearTimeout(cold); clearTimeout(timeout); $('notice').hidden = true; }
}

async function lookup() {
  const typed = $('code').value.trim().toUpperCase();
  fail('device-error', ''); $('device-status').hidden = true;
  if (!/^TVP-\d{4,8}$/.test(typed)) return fail('device-error', 'Digite o código como aparece na TV, por exemplo TVP-123456.');
  $('check').disabled = true;
  try {
    const { status, data } = await api('/api/device?code=' + encodeURIComponent(typed));
    if (status === 404) return fail('device-error', 'Código não encontrado. Abra a tela de assinatura na TV e confira o código.');
    if (status !== 200) return fail('device-error', 'Não foi possível consultar agora. Tente de novo.');
    code = typed; baseline = data.expires_at;
    const pill = $('device-status'); pill.hidden = false; pill.classList.toggle('on', data.active);
    pill.textContent = data.active ? 'Assinatura ativa até ' + fmtDate(data.expires_at) : data.expires_at ? 'Assinatura expirada em ' + fmtDate(data.expires_at) : 'Sem assinatura ativa';
    show('s-plans');
  } catch { fail('device-error', 'Sem conexão com o servidor. Verifique a internet e tente de novo.'); }
  finally { $('check').disabled = false; }
}

function renderPlans() {
  const box = $('plans');
  CONFIG.PLANS.forEach((p) => {
    const b = document.createElement('button');
    b.className = 'plan'; b.dataset.key = p.key;
    if (p.badge) { const s = document.createElement('span'); s.className = 'badge'; s.textContent = p.badge; b.appendChild(s); }
    const left = document.createElement('div'), l1 = document.createElement('b'), l2 = document.createElement('small');
    l1.textContent = p.label; l2.textContent = money(p.price / p.months) + ' por mês';
    left.append(l1, l2);
    const price = document.createElement('div'); price.className = 'price'; price.textContent = money(p.price);
    b.append(left, price);
    b.onclick = () => select(p.key);
    box.appendChild(b);
  });
  select('6m');
}
function select(key) {
  plan = key;
  document.querySelectorAll('.plan').forEach((n) => n.classList.toggle('sel', n.dataset.key === key));
  const p = CONFIG.PLANS.find((x) => x.key === key);
  $('pay').textContent = 'Gerar Pix • ' + money(p.price);
}

async function checkout(method) {
  if (busy) return; busy = true; fail('pay-error', '');
  $('pay').disabled = true;
  try {
    const { status, data } = await api('/api/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, plan, method }) });
    if (status !== 200) return fail('pay-error', status === 404 ? 'Código não encontrado. Confira a TV.' : 'Não foi possível gerar o pagamento. Tente de novo em instantes.');
    if (method === 'card') return (location.href = data.init_point);
    $('qr').src = 'data:image/png;base64,' + data.qr_base64;
    $('pix-code').value = data.qr_code;
    show('s-pix'); $('s-device').hidden = true;
    startTimer(Date.parse(data.expires_at)); startPolling();
  } catch { fail('pay-error', 'Sem conexão com o servidor. Tente de novo.'); }
  finally { busy = false; $('pay').disabled = false; }
}

function startTimer(until) {
  clearInterval(countdown);
  const tick = () => {
    const left = Math.max(0, Math.floor((until - Date.now()) / 1000));
    $('timer').textContent = String(Math.floor(left / 60)).padStart(2, '0') + ':' + String(left % 60).padStart(2, '0');
    if (left === 0) { clearInterval(countdown); $('timer').textContent = 'expirado'; toast('Pix expirado. Gere outro.'); }
  };
  tick(); countdown = setInterval(tick, 1000);
}

// Confirma quando a validade passa da que existia antes do pagamento (vale também para renovações)
function startPolling() {
  clearInterval(pollTimer);
  pollTimer = setInterval(async () => {
    try {
      const { status, data } = await api('/api/device?code=' + encodeURIComponent(code));
      if (status === 200 && data.active && data.expires_at !== baseline) finish(data.expires_at);
    } catch { /* tenta de novo no próximo ciclo */ }
  }, 5000);
}
function finish(expires) {
  clearInterval(pollTimer); clearInterval(countdown);
  $('until').textContent = fmtDate(expires);
  ['s-device', 's-plans', 's-pix'].forEach((s) => ($(s).hidden = true));
  $('s-done').hidden = false;
}

$('check').onclick = lookup;
$('code').onkeydown = (e) => e.key === 'Enter' && lookup();
$('pay').onclick = () => checkout('pix');
$('card').onclick = () => checkout('card');
$('back').onclick = () => { clearInterval(pollTimer); clearInterval(countdown); $('s-pix').hidden = true; show('s-plans'); };
$('copy').onclick = async () => {
  const text = $('pix-code').value;
  try { await navigator.clipboard.writeText(text); } catch { $('pix-code').select(); document.execCommand('copy'); }
  toast('Código Pix copiado!');
};
if (CONFIG.WHATSAPP) { $('support').href = 'https://wa.me/' + CONFIG.WHATSAPP + '?text=' + encodeURIComponent('Olá! Preciso de ajuda com a assinatura do IpTV+.'); $('support').hidden = false; }

renderPlans();
const fromUrl = new URLSearchParams(location.search).get('code');
if (fromUrl) { $('code').value = fromUrl.toUpperCase(); lookup(); }
