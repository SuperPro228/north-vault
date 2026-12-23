import { JsonRpcProvider, isAddress, getAddress, parseEther, formatEther } from 'ethers';
import { newWallet, seal, unseal, validateVault } from './vault.js';
import { connectCloud } from './cloud.js';
import defaultConfig from './firebase-config.json';

const $ = id => document.getElementById(id);
const localKey = 'north-vault-record-v1';
const configKey = 'north-vault-firebase-v1';
let record = null, wallet = null, cloud = null, user = null, syncing = false;
let review = null, lockTimer, balanceRequest = 0;
const networks = {
  sepolia: { id: 11155111n, url: 'https://ethereum-sepolia-rpc.publicnode.com', name: 'Sepolia' },
  mainnet: { id: 1n, url: 'https://ethereum-rpc.publicnode.com', name: 'Ethereum' }
};
function message(text, error = false) {
  $('notice').textContent = text;
  $('notice').className = error ? 'error' : '';
}
function fail(err) {
  const text = err?.shortMessage || err?.message || 'Неизвестная ошибка';
  message(text, true);
}
function action(id, event, fn) {
  $(id).addEventListener(event, e => {
    if (event === 'submit') e.preventDefault();
    Promise.resolve().then(() => fn(e)).catch(fail);
  });
}
function readRecord() {
  const raw = localStorage.getItem(localKey);
  if (!raw) return null;
  const r = JSON.parse(raw);
  validateVault(r.vault);
  if (typeof r.rev !== 'string' || typeof r.parent !== 'string' || typeof r.dirty !== 'boolean') throw new Error('Повреждена локальная запись');
  return r;
}
function save(r) {
  localStorage.setItem(localKey, JSON.stringify(r));
  record = r;
}
function render() {
  $('locked').hidden = !!wallet;
  $('wallet').hidden = !wallet;
  $('sendCard').hidden = !wallet;
  $('status').textContent = wallet ? 'Открыт' : 'Заблокирован';
  $('accessButton').disabled = !record;
  $('create').disabled = !!record;
  $('restore').disabled = false;
  $('address').textContent = wallet ? wallet.address : '';
  $('cloudActions').hidden = !user;
  $('authForm').hidden = !!user;
  $('cloudState').textContent = user ? 'Вход выполнен: ' + (user.email || user.uid) :
    cloud ? 'Firebase подключён. Войдите или зарегистрируйтесь.' : 'Firebase не настроен';
}
function touch() {
  clearTimeout(lockTimer);
  if (wallet) lockTimer = setTimeout(() => { lock(); message('Кошелёк заблокирован по таймеру.'); }, 300000);
}
function lock() {
  wallet = null; review = null; balanceRequest++;
  $('review').hidden = true; $('balance').textContent = '— ETH';
  $('password').value = ''; $('passwordRepeat').value = ''; $('recipient').value = ''; $('amount').value = '';
  clearTimeout(lockTimer); render();
}
function opened(w) { wallet = w; $('password').value = ''; $('passwordRepeat').value = ''; render(); touch(); refresh().catch(fail); }
async function refresh() {
  if (!wallet) return;
  const request = ++balanceRequest, address = wallet.address, n = networks[$('network').value];
  $('balance').textContent = 'Загрузка…';
  const p = new JsonRpcProvider(n.url);
  try {
    if ((await p.getNetwork()).chainId !== n.id) throw new Error('RPC вернул неверную сеть');
    const balance = await p.getBalance(address);
    if (request === balanceRequest && wallet?.address === address) $('balance').textContent = formatEther(balance) + ' ETH';
  } catch (err) {
    if (request === balanceRequest) $('balance').textContent = 'Недоступен';
    throw err;
  } finally { p.destroy(); }
}
async function maybeSync() { if (user && record) await synchronize(); }
async function synchronize() {
  if (!cloud || !user) throw new Error('Сначала войдите в Firebase');
  if (syncing) return;
  syncing = true;
  try {
    const current = record;
    const result = await cloud.transact(remote => {
      if (remote) { validateVault(remote.vault); if (typeof remote.rev !== 'string' || typeof remote.parent !== 'string') throw new Error('Неверная облачная запись'); }
      if (!current) return { pull: remote };
      if (remote?.rev === current.rev) return { clean: true };
      if (!remote || (current.dirty && remote.rev === current.parent)) {
        const write = { vault: current.vault, rev: current.rev, parent: current.parent };
        return { write, clean: true };
      }
      if (!current.dirty && remote.parent === current.rev) return { pull: remote };
      throw new Error('Конфликт версий. Сохраните резервную копию и выберите загрузку из облака.');
    });
    if (record?.rev !== current?.rev) return;
    if (result.pull) {
      save({ vault: result.pull.vault, rev: result.pull.rev, parent: result.pull.parent, dirty: false });
      lock();
    } else if (result.clean && current) save({ ...current, dirty: false });
    render();
  } finally { syncing = false; }
}
function initCloud() {
  const raw = localStorage.getItem(configKey);
  const config = raw ? JSON.parse(raw) : defaultConfig;
  if (!config?.apiKey || !config?.projectId || !config?.authDomain || !config?.appId) return;
  cloud = connectCloud(config, u => {
    user = u; render();
    if (u) synchronize().catch(fail);
  }, () => synchronize().catch(fail), fail);
}
action('accessForm', 'submit', async () => {
  if (!record) throw new Error('Создайте или восстановите кошелёк');
  const w = await unseal(record.vault, $('password').value);
  message('Кошелёк открыт.'); opened(w);
});
action('create', 'click', async () => {
  if (record) throw new Error('Кошелёк уже существует');
  const password = $('password').value;
  if (password.length < 12) throw new Error('Введите пароль контейнера длиной минимум 12 символов');
  if (password !== $('passwordRepeat').value) throw new Error('Пароли не совпадают');
  if (!confirm('Создать новый кошелёк с этим паролем? Убедитесь, что вы сможете его сохранить.')) return;
  $('create').disabled = true; $('restore').disabled = true; $('accessButton').disabled = true;
  try {
  const w = newWallet();
  const vault = await seal(w.privateKey, password);
  save({ vault, rev: crypto.randomUUID(), parent: '', dirty: true });
  opened(w); message('Кошелёк создан. Сохраните резервную копию.');
  await maybeSync();
  } finally { render(); }
});
action('restore', 'change', async e => {
  const file = e.target.files[0]; e.target.value = '';
  if (!file) return;
  if (file.size > 4096) throw new Error('Слишком большой файл');
  const vault = validateVault(JSON.parse(await file.text()));
  const w = await unseal(vault, $('password').value);
  if (record && !confirm('Заменить локальный кошелёк? Сначала сохраните его копию.')) return;
  save({ vault, rev: crypto.randomUUID(), parent: record?.rev || '', dirty: true });
  opened(w); message('Контейнер восстановлен.'); await maybeSync();
});
action('lock', 'click', () => { lock(); message('Кошелёк заблокирован.'); });
action('refresh', 'click', refresh);
action('network', 'change', () => { review = null; $('review').hidden = true; return refresh(); });
action('copy', 'click', async () => { await navigator.clipboard.writeText(wallet.address); message('Адрес скопирован.'); });
action('backup', 'click', () => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(record.vault)], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = 'north-vault-backup.json'; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  message('Зашифрованная копия подготовлена.');
});
action('sendForm', 'submit', async () => {
  if (!wallet) throw new Error('Разблокируйте кошелёк');
  review = null; $('review').hidden = true;
  const address = getAddress($('recipient').value.trim());
  if (!isAddress(address)) throw new Error('Неверный адрес');
  const amount = parseEther($('amount').value.trim());
  if (amount <= 0n) throw new Error('Сумма должна быть больше нуля');
  const n = networks[$('network').value], sender = wallet.address;
  const p = new JsonRpcProvider(n.url);
  try {
    if ((await p.getNetwork()).chainId !== n.id) throw new Error('Неверная сеть RPC');
    const gas = await p.estimateGas({ from: sender, to: address, value: amount });
    const fees = await p.getFeeData();
    if (fees.maxFeePerGas == null || fees.maxPriorityFeePerGas == null) throw new Error('RPC не поддерживает комиссии EIP-1559');
    const maxCost = amount + gas * fees.maxFeePerGas;
    if (await p.getBalance(sender) < maxCost) throw new Error('Недостаточно ETH для суммы и максимальной комиссии');
    if (wallet?.address !== sender || networks[$('network').value] !== n) throw new Error('Кошелёк или сеть изменились');
    review = { address, amount, gas, maxFeePerGas: fees.maxFeePerGas, maxPriorityFeePerGas: fees.maxPriorityFeePerGas, n, sender };
    $('reviewText').textContent = 'Сеть: ' + n.name + '\nПолучатель: ' + address + '\nСумма: ' + formatEther(amount) + ' ETH\nМакс. комиссия: ' + formatEther(gas * fees.maxFeePerGas) + ' ETH';
    $('review').hidden = false;
  } finally { p.destroy(); }
});
action('cancelSend', 'click', () => { review = null; $('review').hidden = true; });
action('confirmSend', 'click', async () => {
  const r = review;
  if (!r || !wallet || wallet.address !== r.sender || networks[$('network').value] !== r.n) throw new Error('Повторите проверку перевода');
  review = null; $('review').hidden = true; $('confirmSend').disabled = true;
  const p = new JsonRpcProvider(r.n.url);
  try {
    if ((await p.getNetwork()).chainId !== r.n.id) throw new Error('Неверная сеть RPC');
    if (!wallet || wallet.address !== r.sender) throw new Error('Кошелёк заблокирован');
    const tx = await wallet.connect(p).sendTransaction({
      to: r.address, value: r.amount, gasLimit: r.gas, chainId: r.n.id,
      maxFeePerGas: r.maxFeePerGas, maxPriorityFeePerGas: r.maxPriorityFeePerGas
    });
    message('Транзакция отправлена. Хеш: ' + tx.hash);
    $('recipient').value = ''; $('amount').value = '';
  } finally { p.destroy(); $('confirmSend').disabled = false; }
});
action('configForm', 'submit', () => {
  const c = JSON.parse($('configInput').value);
  if (!c.apiKey || !c.authDomain || !c.projectId || !c.appId) throw new Error('Нужны apiKey, authDomain, projectId и appId');
  localStorage.setItem(configKey, JSON.stringify(c)); location.reload();
});
function requireCloud() { if (!cloud) throw new Error('Сначала настройте Firebase'); }
action('authForm', 'submit', async () => {
  requireCloud(); await cloud.login($('email').value.trim(), $('authPassword').value); $('authPassword').value = '';
});
action('register', 'click', async () => {
  requireCloud(); if (!$('authForm').reportValidity()) return;
  await cloud.register($('email').value.trim(), $('authPassword').value); $('authPassword').value = '';
});
action('logout', 'click', async () => { await cloud.logout(); message('Вы вышли из Firebase.'); });
action('sync', 'click', async () => { await synchronize(); message('Синхронизация завершена.'); });
action('pull', 'click', async () => {
  requireCloud(); const remote = await cloud.read();
  if (!remote) throw new Error('В облаке нет контейнера');
  validateVault(remote.vault);
  if (typeof remote.rev !== 'string' || typeof remote.parent !== 'string') throw new Error('Неверная облачная запись');
  if (!confirm('Заменить локальный контейнер облачным? Сохраните локальную копию заранее.')) return;
  save({ vault: remote.vault, rev: remote.rev, parent: remote.parent, dirty: false });
  lock(); message('Контейнер загружен. Введите его пароль.');
});
document.addEventListener('pointerdown', touch);
document.addEventListener('keydown', touch);
window.addEventListener('storage', e => {
  if (e.key === localKey) { try { record = readRecord(); lock(); message('Локальный контейнер изменён в другой вкладке.'); } catch (err) { fail(err); } }
});
try { record = readRecord(); render(); initCloud(); } catch (err) { fail(err); render(); }
