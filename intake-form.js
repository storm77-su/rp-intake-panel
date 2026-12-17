const form = document.querySelector('#candidate-form');
const button = form.querySelector('button[type="submit"]');
const messages = document.querySelector('#form-messages');
const confirmation = document.querySelector('#form-confirmation');
const requestId = form.elements.namedItem('id');
const screenshot = form.elements.namedItem('screenshot');

const attachmentHelp = 'Укажите HTTPS-ссылку на скриншот или оставьте это поле пустым.';
const connectionHelp = 'Не удалось связаться с сервером заявок. Ответы остались в форме. Повторите отправку или скопируйте ответы.';

requestId.value = crypto.randomUUID();
button.disabled = false;

function showMessages(errors, actionLabel, action) {
  const list = document.createElement('ul');
  for (const error of errors) {
    const item = document.createElement('li');
    item.textContent = error;
    list.append(item);
  }
  messages.replaceChildren(list);
  if (action) {
    const actions = document.createElement('div');
    actions.className = 'form-actions';
    const next = document.createElement('button');
    next.type = 'button';
    next.className = 'button secondary';
    next.textContent = actionLabel;
    next.addEventListener('click', action);
    actions.append(next);
    messages.append(actions);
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
  const timeout = setTimeout(() => controller.abort(), 9000);
  try {
    const response = await fetch(form.dataset.endpoint, {
      method: 'POST', body, credentials: 'omit', redirect: 'error', signal: controller.signal,
    });
    if (response.status >= 500) throw new Error('Submission service unavailable');
    return { ok: response.ok, result: await response.json() };
  } finally {
    clearTimeout(timeout);
  }
}

screenshot.addEventListener('input', () => screenshot.removeAttribute('aria-invalid'));

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (button.disabled) return;
  if (!validAttachment(screenshot.value.trim())) {
    screenshot.setAttribute('aria-invalid', 'true');
    showMessages([attachmentHelp], 'Отправить без скриншота', () => {
      screenshot.value = '';
      screenshot.removeAttribute('aria-invalid');
      form.requestSubmit();
    });
    return;
  }
  button.disabled = true;
  button.textContent = 'Отправляем…';
  messages.hidden = true;
  const body = new URLSearchParams(new FormData(form));

  try {
    const { ok, result } = await send(body).catch(() => send(body));
    if (!ok) {
      showMessages(result.errors ?? ['Не удалось отправить заявку. Попробуйте ещё раз.']);
      return;
    }
    if (!/^СУ-[A-F0-9]{8}$/.test(result.reference ?? '')) throw new Error('Invalid receipt');

    form.reset();
    form.hidden = true;
    confirmation.querySelector('.reference').textContent = result.reference;
    confirmation.hidden = false;
    confirmation.focus();
  } catch {
    showMessages([connectionHelp], 'Скопировать ответы', copyAnswers);
  } finally {
    button.textContent = 'Отправить заявку';
    button.disabled = false;
  }
});
