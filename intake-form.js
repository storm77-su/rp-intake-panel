const form = document.querySelector('#candidate-form');
const button = form.querySelector('button[type="submit"]');
const messages = document.querySelector('#form-messages');
const confirmation = document.querySelector('#form-confirmation');
const requestId = form.elements.namedItem('id');

requestId.value = crypto.randomUUID();
button.disabled = false;

function showMessages(errors) {
  const list = document.createElement('ul');
  for (const error of errors) {
    const item = document.createElement('li');
    item.textContent = error;
    list.append(item);
  }
  messages.replaceChildren(list);
  messages.hidden = false;
  messages.focus();
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (button.disabled) return;
  button.disabled = true;
  button.textContent = 'Отправляем…';
  messages.hidden = true;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);

  try {
    const response = await fetch(form.dataset.endpoint, {
      method: 'POST',
      body: new URLSearchParams(new FormData(form)),
      credentials: 'omit',
      redirect: 'error',
      signal: controller.signal,
    });
    const result = await response.json();
    if (!response.ok) {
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
    showMessages(['Не удалось подтвердить отправку. Ответы остались в форме. Попробуйте ещё раз.']);
  } finally {
    clearTimeout(timeout);
    button.textContent = 'Отправить заявку';
    button.disabled = false;
  }
});
