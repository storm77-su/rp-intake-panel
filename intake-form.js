const form = document.querySelector('#candidate-form');
const button = form.querySelector('button[type="submit"]');
const messages = document.querySelector('#form-messages');
const confirmation = document.querySelector('#form-confirmation');
const requestId = form.elements.namedItem('id');
const screenshot = form.elements.namedItem('screenshot');
const receiver = new URL(form.dataset.receiver ?? '/applications/receive', form.dataset.endpoint);
const pendingKey = 'rp-intake:pending-application';
const draftLifetime = 24 * 60 * 60 * 1000;
const draftFields = ['nickname', 'discord', 'rank', 'screenshot', 'experience', 'availability'];

const attachmentHelp = 'Укажите HTTPS-ссылку на скриншот или оставьте это поле пустым.';
let pending = readPending();
let onDevice = Boolean(pending);
let retryTimer;

if (pending) {
  const draft = new URLSearchParams(pending.body);
  requestId.value = draft.get('id');
  for (const name of draftFields) form.elements.namedItem(name).value = draft.get(name) ?? '';
  form.elements.namedItem('consent').checked = draft.get('consent') === 'yes';
} else {
  requestId.value = crypto.randomUUID();
}
button.disabled = false;

function readPending() {
  try {
    const saved = JSON.parse(localStorage.getItem(pendingKey));
    if (saved && Date.now() - saved.since < draftLifetime && typeof saved.body === 'string') {
      const id = new URLSearchParams(saved.body).get('id');
      if (/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id ?? '')) return saved;
    }
    localStorage.removeItem(pendingKey);
  } catch {}
  return null;
}

function rememberPending(body) {
  const encoded = body.toString();
  if (pending?.body !== encoded) pending = { body: encoded, since: Date.now() };
  try {
    localStorage.setItem(pendingKey, JSON.stringify(pending));
    onDevice = true;
  } catch {
    onDevice = false;
  }
}

function clearPending() {
  pending = null;
  onDevice = false;
  clearTimeout(retryTimer);
  try { localStorage.removeItem(pendingKey); } catch {}
}

function showMessages(errors, actions = []) {
  const list = document.createElement('ul');
  for (const error of errors) {
    const item = document.createElement('li');
    item.textContent = error;
    list.append(item);
  }
  messages.replaceChildren(list);
  if (actions.length) {
    const controls = document.createElement('div');
    controls.className = 'form-actions';
    for (const [label, action] of actions) {
      const control = document.createElement('button');
      control.type = 'button';
      control.className = 'button secondary';
      control.textContent = label;
      control.addEventListener('click', action);
      controls.append(control);
    }
    messages.append(controls);
  }
  messages.hidden = false;
  messages.focus();
}

function validAttachment(value) {
  if (!value) return true;
  if (/\s/.test(value)) return false;
  try {
    const address = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : 'https://' + value;
    const link = new URL(address);
    const host = link.hostname.replace(/\.$/, '');
    return link.protocol === 'https:' && host.includes('.') && /[a-z]/i.test(host.split('.').pop()) && !link.username && !link.password;
  } catch {
    return false;
  }
}

async function copyAnswers(event) {
  const button = event.currentTarget;
  const data = new FormData(form);
  const draft = ['Заявка в Следственное управление', ...[
    ['Игровой ник и статический ID', 'nickname'], ['Discord', 'discord'], ['Игровой ранг', 'rank'],
    ['Скриншот', 'screenshot'], ['Игровой опыт', 'experience'], ['Онлайн и часовой пояс', 'availability'],
  ].map(([label, key]) => `${label} — ${data.get(key) || '—'}`), 'Конфиденциальность — согласие подтверждено'].join('\n');
  try {
    await navigator.clipboard.writeText(draft);
    button.textContent = 'Ответы скопированы';
  } catch {
    const field = document.createElement('textarea');
    field.readOnly = true;
    field.value = draft;
    field.setAttribute('aria-label', 'Текст для копирования');
    button.replaceWith(field);
    field.select();
  }
}

async function send(body) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const response = await fetch(form.dataset.endpoint, {
      method: 'POST', body, credentials: 'omit', redirect: 'error', signal: controller.signal,
    });
    if (![201, 400, 422].includes(response.status)) throw new Error('Submission service unavailable');
    return { status: response.status, result: await response.json() };
  } finally {
    clearTimeout(timeout);
  }
}

function sendInFrame(body) {
  return new Promise((resolve, reject) => {
    const frame = document.createElement('iframe');
    frame.name = `application-${crypto.randomUUID()}`;
    frame.hidden = true;
    frame.title = 'Подтверждение заявки';
    frame.setAttribute('credentialless', '');
    frame.setAttribute('sandbox', 'allow-forms allow-scripts allow-same-origin');
    const outgoing = document.createElement('form');
    outgoing.hidden = true;
    outgoing.method = 'post';
    outgoing.action = receiver.href;
    outgoing.target = frame.name;
    for (const [name, value] of body) {
      const input = document.createElement('input');
      input.type = 'hidden';
      input.name = name;
      input.value = value;
      outgoing.append(input);
    }

    function finish(receipt) {
      clearTimeout(timeout);
      window.removeEventListener('message', receive);
      outgoing.remove();
      frame.remove();
      if (receipt) resolve(receipt);
      else reject(new Error('No submission receipt'));
    }

    function receive(event) {
      if (event.origin !== receiver.origin || event.source !== frame.contentWindow) return;
      if (event.data?.type !== 'application-receipt') return;
      finish([201, 400, 422].includes(event.data.status) ? event.data : null);
    }

    const timeout = setTimeout(() => finish(null), 9000);
    window.addEventListener('message', receive);
    document.body.append(frame, outgoing);
    try { HTMLFormElement.prototype.submit.call(outgoing); } catch { finish(null); }
  });
}

function retryPending() {
  if (pending && Date.now() - pending.since >= draftLifetime) {
    clearPending();
    showMessages(['Время автоматической отправки истекло. Ответы остались в форме.'], [['Скопировать ответы', copyAnswers]]);
  }
  if (pending && !button.disabled && navigator.onLine !== false && !document.hidden) form.requestSubmit();
}

function scheduleRetry() {
  clearTimeout(retryTimer);
  if (!pending) return;
  retryTimer = setTimeout(() => {
    retryPending();
    scheduleRetry();
  }, 30000);
}

screenshot.addEventListener('input', () => screenshot.removeAttribute('aria-invalid'));
form.addEventListener('input', () => {
  if (pending) clearPending();
});
window.addEventListener('online', retryPending);

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (button.disabled) return;
  if (!validAttachment(screenshot.value.trim())) {
    screenshot.setAttribute('aria-invalid', 'true');
    showMessages([attachmentHelp], [['Отправить без скриншота', () => {
      screenshot.value = '';
      screenshot.removeAttribute('aria-invalid');
      form.requestSubmit();
    }]]);
    return;
  }
  button.disabled = true;
  button.textContent = 'Отправляем…';
  messages.hidden = true;
  const body = new URLSearchParams(new FormData(form));
  rememberPending(body);

  try {
    if (navigator.onLine === false) throw new Error('Offline');
    const { status, result } = await send(body).catch(() => sendInFrame(body));
    if (status !== 201) {
      clearPending();
      showMessages(result.errors ?? ['Не удалось отправить заявку. Попробуйте ещё раз.']);
      return;
    }
    if (result.reference !== 'СУ-' + body.get('id').slice(0, 8).toUpperCase()) throw new Error('Invalid receipt');

    clearPending();
    form.reset();
    form.hidden = true;
    confirmation.querySelector('.reference').textContent = result.reference;
    confirmation.hidden = false;
    confirmation.focus();
  } catch {
    const notice = onDevice
      ? 'Ответы сохранены в этом браузере. Форма повторит отправку, когда связь восстановится, пока страница открыта или при следующем открытии.'
      : 'Ответы остались в форме. Оставьте страницу открытой для повторной отправки или скопируйте ответы.';
    const actions = [['Скопировать ответы', copyAnswers]];
    if (pending) actions.push(['Остановить повторную отправку', () => {
      clearPending();
      showMessages(['Повторная отправка остановлена. Ответы остались в форме.'], [['Скопировать ответы', copyAnswers]]);
    }]);
    showMessages([notice], actions);
  } finally {
    button.textContent = 'Отправить заявку';
    button.disabled = false;
    scheduleRetry();
  }
});

if (pending) {
  retryPending();
  scheduleRetry();
}
